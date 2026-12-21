import React from 'react'
import Button from './button'
import { scrollAppBodyToTop } from '../../lib/use-gamepad-navigation'
import { useTranslation } from 'react-i18next'
import { gridItemsThatFit } from '../../../shared/gridLayout'

const GRID_TILE_WIDTH = 145
const GRID_TILE_HEIGHT = 155
const GRID_COLUMN_GAP = 16
const GRID_ROW_GAP = 8
// Same inset as h2.title and the catalog filter row.
const GRID_INLINE_INSET = 20

interface ViewportGridProps {
    drawPagination?:boolean;
    maxHeight?:number;
    children;
}

function ViewportGrid({
    drawPagination = false,
    maxHeight = -1,
    children,
}: ViewportGridProps) {
    const randomId = React.useId()
    const [showItems, setShowItems] = React.useState(9999)
    const [page, setPage] = React.useState(0)
    const { t } = useTranslation()

    const totalChildren = React.Children.count(children)

    React.useEffect(() => {
        const totalPages = Math.ceil(totalChildren / showItems)
        if(totalPages > 0 && page >= totalPages){
            setPage(0)
        }
    }, [totalChildren, showItems, page])

    React.useEffect(() => {
        // Mount
        let resizeLastUpdate = Date.now()

        const resizeEvent = () => {
            const now = Date.now()
            if(now-resizeLastUpdate > 250){
                const element = document.getElementById('component_viewportgrid_'+randomId)

                if(element === null || element.parentElement === null || element.parentElement.parentElement === null)
                    return

                const parentHeight = element.parentElement.parentElement.offsetTop+element.parentElement.parentElement.clientHeight
                // const parentWidth = element.parentElement.parentElement.offsetLeft+element.parentElement.parentElement.clientWidth
                let newElementHeight = (maxHeight < 0) ? (parentHeight-element.offsetTop) : maxHeight

                if(drawPagination === true){
                    newElementHeight = newElementHeight-32
                }

                element.style.height = newElementHeight+'px'
                // element.style.width = newElementHeight+'px'

                let itemsShown = calculateChildrenInViewportCouldFit(element)
                if (itemsShown < 6){
                    itemsShown = 6
                }

                resizeLastUpdate = Date.now()
                setShowItems(itemsShown)
            }

            const totalPages = Math.ceil(React.Children.count(children)/showItems)
            if(totalPages !== 0 && totalPages <= page){
                console.log('Page is too high, resetting to: ', totalPages, page)
                setPage(0)
            }
        }

        resizeEvent()
        const resizeInterval = setInterval(() => {
            resizeEvent()
        }, 250)

        return () => {
            clearInterval(resizeInterval)
        }
    })

    function calculateChildrenInViewportCouldFit(element:HTMLElement){

        // Get First child
        if(element.childNodes[0] !== undefined){
            const childNode = (element.childNodes[0] as HTMLElement)
            const objHeight = (maxHeight < 0) ? childNode.clientHeight : maxHeight
            const objWidth = childNode.clientWidth

            const style = window.getComputedStyle(element)
            const innerWidth = element.clientWidth - (parseFloat(style.paddingLeft) || 0) - (parseFloat(style.paddingRight) || 0)
            const itemsPerRow = gridItemsThatFit(innerWidth, objWidth, GRID_COLUMN_GAP)
            const itemsPerColumn = gridItemsThatFit(element.clientHeight, objHeight, GRID_ROW_GAP)

            return itemsPerRow*itemsPerColumn
        } else {
            return 30
        }
    }

    function drawPageButtons(){
        const buttons = []
        const totalPages = Math.ceil(React.Children.count(children)/showItems)

        buttons.push((<Button key="page_prev" dataGamepadPagePrev={true} onClick={ prevPage } disabled={page <= 0} className='btn-small' label={t('page.xCloudLibrary.previousPageBtn')}></Button>))
        for(let i=1; i <= totalPages; i++){
            if(i === 1 || (i > (page-4) && i <= (page+5)) || i === totalPages){
                buttons.push((<Button key={i} label={i.toString()} className={ page === (i-1) ? 'btn-small btn-primary': 'btn-small' } onClick={ () => {
                    gotoPage(i)
                }}></Button>))
            } else {
                if(i === (page-4) || i === (page+6)){
                    buttons.push((<Button key={i} label='...' disabled={true} className={ 'btn-small btn-disabled' }></Button>))
                }
            }
        }
        buttons.push((<Button key="page_next" dataGamepadPageNext={true} onClick={ nextPage } disabled={page >= totalPages-1} className='btn-small' label={t('page.xCloudLibrary.nextPageBtn')}></Button>))

        return buttons
    }

    function nextPage(){
        setPage(page+1)
        scrollAppBodyToTop()
    }

    function prevPage(){
        setPage(page-1)
        scrollAppBodyToTop()
    }

    function gotoPage(page){
        setPage(parseInt(page)-1)
        scrollAppBodyToTop()
    }

    return (
        <React.Fragment>
            <div id={ 'component_viewportgrid_'+randomId } key={ 'component_viewportgrid_'+randomId } style={{
                // Fixed column tracks: every row (including a short last one) shares the same
                // column positions, starts at the inline-start edge and never stretches vertically.
                display: 'grid',
                gridTemplateColumns: `repeat(auto-fill, ${GRID_TILE_WIDTH}px)`,
                gridAutoRows: `${GRID_TILE_HEIGHT}px`,
                columnGap: GRID_COLUMN_GAP,
                rowGap: GRID_ROW_GAP,
                justifyContent: 'start',
                alignContent: 'start',
                paddingInline: GRID_INLINE_INSET,
                marginTop: 25,
                // marginBottom: 25,
                overflow: 'hidden',
                height: (maxHeight < 0) ? 'auto' : maxHeight,
            }}>
                { React.Children.map(children, (child, index) => {
                    const offset = (page*showItems)
                    const limit = (page*showItems)+showItems

                    if(index < offset || index >= limit){
                        return
                    }

                    return ( <div id={ 'title_'+index } style={{
                        height: GRID_TILE_HEIGHT,
                        width: GRID_TILE_WIDTH,
                        // padding: 5,
                        // justifyContent: 'center',
                        // verticalAlign: 'middle'
                    }}>{ React.isValidElement(child) && drawPagination && index === offset ? React.cloneElement(child as React.ReactElement<any>, { initialFocus: true }) : React.cloneElement(child as React.ReactElement<any>) }</div> )
                }) }
            </div>
            { drawPagination === true ? <div id="component_viewportgrid_pagination">
                { drawPageButtons() }
            </div> : '' }
        </React.Fragment>
    )
}

export default ViewportGrid
